# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=xinetd
NUCI_APP_TITLE:=NuCI app: Xinetd Super-Server
NUCI_APP_DEPENDS:=+xinetd
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
