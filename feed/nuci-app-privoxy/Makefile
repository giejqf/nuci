# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=privoxy
NUCI_APP_TITLE:=NuCI app: Privoxy web proxy
NUCI_APP_DEPENDS:=+privoxy
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
