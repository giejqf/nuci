# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=unbound
NUCI_APP_TITLE:=NuCI app: Unbound Recursive DNS
NUCI_APP_DEPENDS:=+unbound-daemon
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
